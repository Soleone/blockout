#include "LevelDesignDoor.h"

#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "UObject/ConstructorHelpers.h"

ALevelDesignDoor::ALevelDesignDoor()
{
	PrimaryActorTick.bCanEverTick = true;

	Root = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	SetRootComponent(Root);

	DoorPivot = CreateDefaultSubobject<USceneComponent>(TEXT("DoorPivot"));
	DoorPivot->SetupAttachment(Root);
	DoorPivot->SetMobility(EComponentMobility::Movable);

	DoorMesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("DoorMesh"));
	DoorMesh->SetupAttachment(DoorPivot);
	DoorMesh->SetMobility(EComponentMobility::Movable);
	DoorMesh->SetCollisionProfileName(TEXT("BlockAll"));

	static ConstructorHelpers::FObjectFinder<UStaticMesh> CubeFinder(TEXT("/Engine/BasicShapes/Cube.Cube"));
	if (CubeFinder.Succeeded())
	{
		DoorMesh->SetStaticMesh(CubeFinder.Object);
	}
}

void ALevelDesignDoor::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	Rebuild();
}

void ALevelDesignDoor::BeginPlay()
{
	Super::BeginPlay();
	bIsOpen = bStartOpen;
	CurrentAlpha = bStartOpen ? 1.0f : 0.0f;
	TargetAlpha = CurrentAlpha;
	UpdatePose();
}

void ALevelDesignDoor::Rebuild()
{
	if (DoorMaterial)
	{
		DoorMesh->SetMaterial(0, DoorMaterial);
	}
	bIsOpen = bStartOpen;
	CurrentAlpha = bStartOpen ? 1.0f : 0.0f;
	TargetAlpha = CurrentAlpha;
	UpdatePose();
}

void ALevelDesignDoor::Open()
{
	bIsOpen = true;
	TargetAlpha = 1.0f;
}

void ALevelDesignDoor::Close()
{
	if (bOneShot && bIsOpen)
	{
		return;
	}
	bIsOpen = false;
	TargetAlpha = 0.0f;
}

void ALevelDesignDoor::Toggle()
{
	if (bIsOpen)
	{
		Close();
	}
	else
	{
		Open();
	}
}

void ALevelDesignDoor::SetOpenImmediate(bool bNewOpen)
{
	bIsOpen = bNewOpen;
	CurrentAlpha = bNewOpen ? 1.0f : 0.0f;
	TargetAlpha = CurrentAlpha;
	UpdatePose();
}

void ALevelDesignDoor::UpdatePose()
{
	const float SmoothAlpha = FMath::SmoothStep(0.0f, 1.0f, CurrentAlpha);
	if (bHingeMode)
	{
		const FVector Axis = HingeAxis.GetSafeNormal();
		const FQuat Rot = Axis.IsNearlyZero()
			? FQuat::Identity
			: FQuat(Axis, FMath::DegreesToRadians(HingeAngleDeg * SmoothAlpha));
		DoorPivot->SetRelativeLocationAndRotation(FVector::ZeroVector, Rot);
		DoorMesh->SetRelativeLocation(ClosedMeshOffset);
		DoorMesh->SetRelativeScale3D(ClosedSize / 100.0f);
	}
	else
	{
		DoorPivot->SetRelativeLocationAndRotation(FVector::ZeroVector, FQuat::Identity);
		DoorMesh->SetRelativeLocation(OpenOffset * SmoothAlpha);
		const FVector Size = FMath::Lerp(ClosedSize, OpenSize, SmoothAlpha);
		DoorMesh->SetRelativeScale3D(Size / 100.0f);
	}
}

void ALevelDesignDoor::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (FMath::IsNearlyEqual(CurrentAlpha, TargetAlpha, 0.001f))
	{
		return;
	}
	const float Rate = 1.0f / FMath::Max(0.1f, MoveDuration);
	CurrentAlpha = FMath::FInterpConstantTo(CurrentAlpha, TargetAlpha, DeltaSeconds, Rate);
	UpdatePose();
}
