#include "LevelDesignLadder.h"

#include "Components/BoxComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "UObject/ConstructorHelpers.h"

ALevelDesignLadder::ALevelDesignLadder()
{
	PrimaryActorTick.bCanEverTick = false;

	Root = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	SetRootComponent(Root);

	LeftRail = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("LeftRail"));
	LeftRail->SetupAttachment(Root);
	LeftRail->SetCollisionProfileName(TEXT("NoCollision"));

	RightRail = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("RightRail"));
	RightRail->SetupAttachment(Root);
	RightRail->SetCollisionProfileName(TEXT("NoCollision"));

	Rungs = CreateDefaultSubobject<UInstancedStaticMeshComponent>(TEXT("Rungs"));
	Rungs->SetupAttachment(Root);
	Rungs->SetCollisionProfileName(TEXT("NoCollision"));

	static ConstructorHelpers::FObjectFinder<UStaticMesh> CubeFinder(TEXT("/Engine/BasicShapes/Cube.Cube"));
	if (CubeFinder.Succeeded())
	{
		LeftRail->SetStaticMesh(CubeFinder.Object);
		RightRail->SetStaticMesh(CubeFinder.Object);
		Rungs->SetStaticMesh(CubeFinder.Object);
	}

	ClimbTrigger = CreateDefaultSubobject<UBoxComponent>(TEXT("ClimbTrigger"));
	ClimbTrigger->SetupAttachment(Root);
	ClimbTrigger->SetCollisionProfileName(TEXT("OverlapAllDynamic"));
	ClimbTrigger->SetGenerateOverlapEvents(true);
}

void ALevelDesignLadder::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	Rebuild();
}

void ALevelDesignLadder::Rebuild()
{
	const float SafeH = FMath::Max(100.0f, Height);
	const float SafeW = FMath::Max(40.0f, Width);
	const float SafeSpacing = FMath::Max(20.0f, RungSpacing);
	const float HalfW = SafeW * 0.5f;

	LeftRail->SetRelativeLocation(FVector(0.0f, -HalfW, SafeH * 0.5f));
	LeftRail->SetRelativeScale3D(FVector(0.06f, 0.06f, SafeH / 100.0f));

	RightRail->SetRelativeLocation(FVector(0.0f, HalfW, SafeH * 0.5f));
	RightRail->SetRelativeScale3D(FVector(0.06f, 0.06f, SafeH / 100.0f));

	Rungs->ClearInstances();
	const int32 NumRungs = FMath::Max(2, FMath::FloorToInt(SafeH / SafeSpacing));
	for (int32 i = 1; i < NumRungs; ++i)
	{
		const float Z = i * SafeSpacing;
		const FTransform T(FRotator::ZeroRotator, FVector(0.0f, 0.0f, Z), FVector(0.04f, SafeW / 100.0f, 0.04f));
		Rungs->AddInstance(T);
	}

	if (LadderMaterial)
	{
		LeftRail->SetMaterial(0, LadderMaterial);
		RightRail->SetMaterial(0, LadderMaterial);
		Rungs->SetMaterial(0, LadderMaterial);
	}

	// Climb volume extends in front (+X) of the ladder and slightly above top so you can mount from above or below
	ClimbTrigger->SetBoxExtent(FVector(65.0f, HalfW + 30.0f, (SafeH + 120.0f) * 0.5f));
	ClimbTrigger->SetRelativeLocation(FVector(50.0f, 0.0f, SafeH * 0.5f));
}

FVector ALevelDesignLadder::GetClimbWorldLocation(float HeightAlongLadder) const
{
	const float ClampedZ = FMath::Clamp(HeightAlongLadder, 95.0f, FMath::Max(95.0f, Height));
	return GetActorTransform().TransformPosition(FVector(42.0f, 0.0f, ClampedZ));
}

FVector ALevelDesignLadder::GetTopExitLocation() const
{
	// Step over the top onto the upper ledge behind the rails (-X), keeping feet at top floor level
	return GetActorTransform().TransformPosition(FVector(-60.0f, 0.0f, Height + 20.0f));
}

FVector ALevelDesignLadder::GetBottomExitLocation() const
{
	return GetActorTransform().TransformPosition(FVector(65.0f, 0.0f, 98.0f));
}
