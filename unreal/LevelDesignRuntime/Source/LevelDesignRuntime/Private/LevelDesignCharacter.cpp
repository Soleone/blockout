#include "LevelDesignCharacter.h"

#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/InputComponent.h"
#include "Engine/Engine.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "InputCoreTypes.h"
#include "LevelDesignLadder.h"
#include "LevelDesignLift.h"
#include "LevelDesignSwitch.h"

ALevelDesignCharacter::ALevelDesignCharacter()
{
	PrimaryActorTick.bCanEverTick = true;

	// Matches DEFAULT_PLAYER: radius 35 cm, height 190 cm, eye 175 cm, step 45 cm, walk 600 cm/s, jump 90 cm
	GetCapsuleComponent()->InitCapsuleSize(35.0f, 95.0f);

	UCharacterMovementComponent* Move = GetCharacterMovement();
	Move->MaxStepHeight = 45.0f;
	Move->MaxWalkSpeed = 600.0f;
	Move->JumpZVelocity = 420.0f;
	Move->AirControl = 0.5f;

	FirstPersonCamera = CreateDefaultSubobject<UCameraComponent>(TEXT("FirstPersonCamera"));
	FirstPersonCamera->SetupAttachment(GetCapsuleComponent());
	FirstPersonCamera->SetRelativeLocation(FVector(0.0f, 0.0f, 80.0f));
	FirstPersonCamera->bUsePawnControlRotation = true;
}

void ALevelDesignCharacter::BeginPlay()
{
	Super::BeginPlay();
}

void ALevelDesignCharacter::SetupPlayerInputComponent(UInputComponent* PlayerInputComponent)
{
	Super::SetupPlayerInputComponent(PlayerInputComponent);

	PlayerInputComponent->BindKey(EKeys::W, IE_Pressed, this, &ALevelDesignCharacter::OnWPressed);
	PlayerInputComponent->BindKey(EKeys::W, IE_Released, this, &ALevelDesignCharacter::OnWReleased);
	PlayerInputComponent->BindKey(EKeys::S, IE_Pressed, this, &ALevelDesignCharacter::OnSPressed);
	PlayerInputComponent->BindKey(EKeys::S, IE_Released, this, &ALevelDesignCharacter::OnSReleased);
	PlayerInputComponent->BindKey(EKeys::A, IE_Pressed, this, &ALevelDesignCharacter::OnAPressed);
	PlayerInputComponent->BindKey(EKeys::A, IE_Released, this, &ALevelDesignCharacter::OnAReleased);
	PlayerInputComponent->BindKey(EKeys::D, IE_Pressed, this, &ALevelDesignCharacter::OnDPressed);
	PlayerInputComponent->BindKey(EKeys::D, IE_Released, this, &ALevelDesignCharacter::OnDReleased);

	PlayerInputComponent->BindKey(EKeys::Up, IE_Pressed, this, &ALevelDesignCharacter::OnWPressed);
	PlayerInputComponent->BindKey(EKeys::Up, IE_Released, this, &ALevelDesignCharacter::OnWReleased);
	PlayerInputComponent->BindKey(EKeys::Down, IE_Pressed, this, &ALevelDesignCharacter::OnSPressed);
	PlayerInputComponent->BindKey(EKeys::Down, IE_Released, this, &ALevelDesignCharacter::OnSReleased);
	PlayerInputComponent->BindKey(EKeys::Left, IE_Pressed, this, &ALevelDesignCharacter::OnAPressed);
	PlayerInputComponent->BindKey(EKeys::Left, IE_Released, this, &ALevelDesignCharacter::OnAReleased);
	PlayerInputComponent->BindKey(EKeys::Right, IE_Pressed, this, &ALevelDesignCharacter::OnDPressed);
	PlayerInputComponent->BindKey(EKeys::Right, IE_Released, this, &ALevelDesignCharacter::OnDReleased);

	PlayerInputComponent->BindKey(EKeys::SpaceBar, IE_Pressed, this, &ALevelDesignCharacter::OnJumpPressed);
	PlayerInputComponent->BindKey(EKeys::SpaceBar, IE_Released, this, &ACharacter::StopJumping);
	PlayerInputComponent->BindKey(EKeys::E, IE_Pressed, this, &ALevelDesignCharacter::OnInteractPressed);

	PlayerInputComponent->BindAxisKey(EKeys::MouseX, this, &ALevelDesignCharacter::OnLookX);
	PlayerInputComponent->BindAxisKey(EKeys::MouseY, this, &ALevelDesignCharacter::OnLookY);
}

void ALevelDesignCharacter::OnLookX(float Value)
{
	if (!FMath::IsNearlyZero(Value))
	{
		AddControllerYawInput(Value);
	}
}

void ALevelDesignCharacter::OnLookY(float Value)
{
	if (!FMath::IsNearlyZero(Value))
	{
		AddControllerPitchInput(-Value);
	}
}

void ALevelDesignCharacter::OnJumpPressed()
{
	if (ALevelDesignLadder* Ladder = ActiveLadder.Get())
	{
		DismountLadder(GetActorLocation() + Ladder->GetActorForwardVector() * 35.0f);
		return;
	}
	Jump();
}

void ALevelDesignCharacter::OnInteractPressed()
{
	if (ALevelDesignLadder* Ladder = ActiveLadder.Get())
	{
		DismountLadder(GetActorLocation() + Ladder->GetActorForwardVector() * 35.0f);
		return;
	}

	if (ALevelDesignSwitch* Sw = FindOverlappingSwitch())
	{
		Sw->Activate();
		return;
	}

	if (ALevelDesignLadder* Ladder = FindOverlappingLadder())
	{
		MountLadder(Ladder);
		return;
	}

	if (ALevelDesignLift* Lift = FindOverlappingLift())
	{
		Lift->Toggle();
	}
}

void ALevelDesignCharacter::MountLadder(ALevelDesignLadder* Ladder)
{
	ActiveLadder = Ladder;
	const FVector Local = Ladder->GetActorTransform().InverseTransformPosition(GetActorLocation());
	LadderHeight = FMath::Clamp(Local.Z, 95.0f, FMath::Max(95.0f, Ladder->Height - 10.0f));
	GetCharacterMovement()->StopMovementImmediately();
	GetCharacterMovement()->SetMovementMode(MOVE_Flying);
	SetActorLocation(Ladder->GetClimbWorldLocation(LadderHeight), false, nullptr, ETeleportType::TeleportPhysics);
}

void ALevelDesignCharacter::DismountLadder(const FVector& ExitWorldPos)
{
	ActiveLadder = nullptr;
	GetCharacterMovement()->SetMovementMode(MOVE_Walking);
	SetActorLocation(ExitWorldPos, false, nullptr, ETeleportType::TeleportPhysics);
}

void ALevelDesignCharacter::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);

	ForwardInput = (bWDown ? 1.0f : 0.0f) - (bSDown ? 1.0f : 0.0f);
	RightInput = (bDDown ? 1.0f : 0.0f) - (bADown ? 1.0f : 0.0f);

	if (ALevelDesignLadder* Ladder = ActiveLadder.Get())
	{
		if (!FMath::IsNearlyZero(ForwardInput))
		{
			LadderHeight += ForwardInput * Ladder->ClimbSpeed * DeltaSeconds;
			if (LadderHeight >= Ladder->Height - 5.0f && ForwardInput > 0.0f)
			{
				DismountLadder(Ladder->GetTopExitLocation());
				return;
			}
			if (LadderHeight <= 95.0f && ForwardInput < 0.0f)
			{
				DismountLadder(Ladder->GetBottomExitLocation());
				return;
			}
			SetActorLocation(Ladder->GetClimbWorldLocation(LadderHeight), false, nullptr, ETeleportType::TeleportPhysics);
		}
		UpdateInteractionPrompt();
		return;
	}

	if (!FMath::IsNearlyZero(ForwardInput))
	{
		const FRotator YawRot(0.0f, Controller ? Controller->GetControlRotation().Yaw : GetActorRotation().Yaw, 0.0f);
		AddMovementInput(FRotationMatrix(YawRot).GetUnitAxis(EAxis::X), ForwardInput);
	}
	if (!FMath::IsNearlyZero(RightInput))
	{
		const FRotator YawRot(0.0f, Controller ? Controller->GetControlRotation().Yaw : GetActorRotation().Yaw, 0.0f);
		AddMovementInput(FRotationMatrix(YawRot).GetUnitAxis(EAxis::Y), RightInput);
	}

	UpdateInteractionPrompt();
}

ALevelDesignSwitch* ALevelDesignCharacter::FindOverlappingSwitch() const
{
	TArray<AActor*> Overlapping;
	GetOverlappingActors(Overlapping, ALevelDesignSwitch::StaticClass());
	for (AActor* A : Overlapping)
	{
		if (ALevelDesignSwitch* Sw = Cast<ALevelDesignSwitch>(A))
		{
			if (!Sw->bOneShot || !Sw->IsActivated())
			{
				return Sw;
			}
		}
	}
	return nullptr;
}

ALevelDesignLadder* ALevelDesignCharacter::FindOverlappingLadder() const
{
	TArray<AActor*> Overlapping;
	GetOverlappingActors(Overlapping, ALevelDesignLadder::StaticClass());
	for (AActor* A : Overlapping)
	{
		if (ALevelDesignLadder* Ladder = Cast<ALevelDesignLadder>(A))
		{
			return Ladder;
		}
	}
	return nullptr;
}

ALevelDesignLift* ALevelDesignCharacter::FindOverlappingLift() const
{
	TArray<AActor*> Overlapping;
	GetOverlappingActors(Overlapping, ALevelDesignLift::StaticClass());
	for (AActor* A : Overlapping)
	{
		if (ALevelDesignLift* Lift = Cast<ALevelDesignLift>(A))
		{
			return Lift;
		}
	}
	return nullptr;
}

void ALevelDesignCharacter::UpdateInteractionPrompt()
{
	if (!GEngine)
	{
		return;
	}
	constexpr uint64 PromptKey = 0x4C445052ULL;

	if (ActiveLadder.IsValid())
	{
		GEngine->AddOnScreenDebugMessage(PromptKey, 0.1f, FColor::Cyan, TEXT("Ladder: W/S to climb, Space or E to dismount"));
		return;
	}
	if (ALevelDesignSwitch* Sw = FindOverlappingSwitch())
	{
		GEngine->AddOnScreenDebugMessage(PromptKey, 0.1f, FColor::Yellow, FString::Printf(TEXT("[E] %s"), *Sw->PromptLabel));
		return;
	}
	if (FindOverlappingLadder())
	{
		GEngine->AddOnScreenDebugMessage(PromptKey, 0.1f, FColor::Cyan, TEXT("[E] Climb ladder"));
		return;
	}
	if (FindOverlappingLift())
	{
		GEngine->AddOnScreenDebugMessage(PromptKey, 0.1f, FColor::White, TEXT("Lift: stand on platform or press [E] to send/call"));
	}
}
